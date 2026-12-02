/**
 * The audit engine: one list of rules from every level, one way to run them (all at once, or a rule
 * at a time so a screen stays responsive), marks that silence a finding, and fixes that go through
 * the ordinary edit path. Read-only: nothing here changes the world unless `applyFix` is called, with
 * a draft inside `session.edit`, so every fix is one undoable step.
 */
import { type EditOp, type WorldInputs, stableHash, updateInputs } from "../core/index.ts";
import { latLonToVec, vecToLatLon } from "../core/util.ts";
import { PLACE_RULES } from "./rules/place.ts";
import { SPACE_RULES } from "./rules/space.ts";
import { STORY_RULES } from "./rules/story.ts";
import { SURFACE_RULES } from "./rules/surface.ts";
import { SYSTEM_RULES } from "./rules/system.ts";
import {
  AUDIT_LEVELS,
  type AuditKind,
  type AuditLevel,
  type AuditMark,
  type MarkKind,
} from "./schema.ts";
import {
  type AuditContext,
  type AuditRule,
  type Finding,
  SEVERITY_ORDER,
  type Severity,
  type StageInfo,
} from "./types.ts";
import { LEVEL_TITLES, markKindFor } from "./schema.ts";
import { placeWords } from "./helpers.ts";
import { systemOf } from "../system/link.ts";
import { deriveMoon, hostTideRangeM } from "../system/moons.ts";
import { deriveSources } from "../system/derive.ts";
import { deriveCard, syncPlanetFromSystem } from "../system/link.ts";
import { patchMoon } from "../system/moons.ts";
import { applyFix as applyConstraintFix } from "../travel/constraints.ts";

/** Every rule, in the order the panel lists the levels. */
export const AUDIT_RULES: readonly AuditRule[] = [
  ...SPACE_RULES,
  ...SYSTEM_RULES,
  ...SURFACE_RULES,
  ...PLACE_RULES,
  ...STORY_RULES,
].sort((a, b) => AUDIT_LEVELS.indexOf(a.level) - AUDIT_LEVELS.indexOf(b.level));

export const ruleById = (id: string): AuditRule | undefined => AUDIT_RULES.find((r) => r.id === id);

export const rulesOff = (inputs: Pick<WorldInputs, "audit">): ReadonlySet<string> =>
  new Set(inputs.audit?.rulesOff ?? []);

/** The rules that run for this world: all, less the ones the author switched off. */
export const activeRules = (inputs: Pick<WorldInputs, "audit">): AuditRule[] => {
  const off = rulesOff(inputs);
  return AUDIT_RULES.filter((r) => !off.has(r.id));
};

const SEV = (s: Severity): number => SEVERITY_ORDER.indexOf(s);

/** Problems first, then by level, then by what they say: the same world always lists the same way. */
export function sortFindings(list: readonly Finding[]): Finding[] {
  return [...list].sort(
    (a, b) =>
      SEV(a.severity) - SEV(b.severity) ||
      AUDIT_LEVELS.indexOf(a.level) - AUDIT_LEVELS.indexOf(b.level) ||
      a.key.localeCompare(b.key),
  );
}

/** Runs one rule; a rule that fails is reported as nothing rather than breaking the audit. */
function runRule(rule: AuditRule, ctx: AuditContext): Finding[] {
  if (rule.needsSurface && !ctx.surface) return [];
  try {
    return rule.check(ctx);
  } catch {
    return [];
  }
}

/** The whole audit at once, in the order of the rules. */
export function runAudit(ctx: AuditContext): Finding[] {
  return sortFindings(activeRules(ctx.inputs).flatMap((r) => runRule(r, ctx)));
}

/**
 * The audit a rule at a time: `yieldToUi` is called between rules so a screen can paint, and
 * `onProgress` hears how far it has got. Gives the same list as `runAudit`.
 */
export async function runAuditSliced(
  ctx: AuditContext,
  yieldToUi: () => Promise<void>,
  onProgress?: (done: number, total: number) => void,
  cancelled?: () => boolean,
): Promise<Finding[] | null> {
  const rules = activeRules(ctx.inputs);
  const out: Finding[] = [];
  for (const [i, r] of rules.entries()) {
    if (cancelled?.()) return null;
    out.push(...runRule(r, ctx));
    onProgress?.(i + 1, rules.length);
    await yieldToUi();
  }
  return sortFindings(out);
}

// ---- Marks ----------------------------------------------------------------------------------------------------------------

export const markOf = (inputs: Pick<WorldInputs, "audit">, key: string): AuditMark | undefined =>
  inputs.audit?.marks.find((m) => m.key === key);

/** Findings the author has not set aside. */
export const openFindings = (
  inputs: Pick<WorldInputs, "audit">,
  all: readonly Finding[],
): Finding[] => all.filter((f) => !markOf(inputs, f.key));

/** Findings set aside, with the mark. */
export const setAside = (
  inputs: Pick<WorldInputs, "audit">,
  all: readonly Finding[],
): { finding: Finding; mark: AuditMark }[] =>
  all.flatMap((f) => {
    const mark = markOf(inputs, f.key);
    return mark ? [{ finding: f, mark }] : [];
  });

/** Sets a finding aside (in a draft inside `session.edit`). */
export function markFinding(draft: WorldInputs, f: Finding, as: MarkKind, note = ""): void {
  draft.audit ??= { marks: [], rulesOff: [] };
  draft.audit.marks = draft.audit.marks.filter((m) => m.key !== f.key);
  draft.audit.marks.push({
    key: f.key,
    as,
    note: note.slice(0, 400),
    rule: f.rule,
    label: f.what.slice(0, 200),
    level: f.level,
    where: f.where.label.slice(0, 200),
  });
}

/** "Keep it as it is": sets a finding aside, as "intentional" when there is a reason and "accepted" when not. */
export function keepFinding(draft: WorldInputs, f: Finding, reason = ""): void {
  markFinding(draft, f, markKindFor(reason), reason.trim());
}

/** Takes a mark away: the finding is reported again. */
export function unmarkFinding(draft: WorldInputs, key: string): void {
  if (!draft.audit) return;
  draft.audit.marks = draft.audit.marks.filter((m) => m.key !== key);
}

/** Switches a rule off or on for this world. */
export function setRuleOff(draft: WorldInputs, ruleId: string, off: boolean): void {
  draft.audit ??= { marks: [], rulesOff: [] };
  const set = new Set(draft.audit.rulesOff);
  if (off) set.add(ruleId);
  else set.delete(ruleId);
  draft.audit.rulesOff = [...set].sort();
}

// ---- Counts and filters -----------------------------------------------------------------------------------------

export interface Filter {
  level?: AuditLevel | undefined;
  kind?: AuditKind | undefined;
  severity?: Severity | undefined;
}

export const filterFindings = (list: readonly Finding[], f: Filter): Finding[] =>
  list.filter(
    (x) =>
      (!f.level || x.level === f.level) &&
      (!f.kind || x.kind === f.kind) &&
      (!f.severity || x.severity === f.severity),
  );

export function countBy<K extends string>(
  list: readonly Finding[],
  pick: (f: Finding) => K,
): Map<K, number> {
  const m = new Map<K, number>();
  for (const f of list) m.set(pick(f), (m.get(pick(f)) ?? 0) + 1);
  return m;
}

/** The badge's number and its colour: problems if any, else warnings, else notes. */
export function badgeOf(open: readonly Finding[]): { count: number; worst: Severity | null } {
  const worst = SEVERITY_ORDER.find((s) => open.some((f) => f.severity === s)) ?? null;
  return { count: open.length, worst };
}

// ---- Fixes -----------------------------------------------------------------------------------------------------------------

const asVec = (v: unknown): [number, number, number] | null =>
  Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === "number")
    ? (v as [number, number, number])
    : null;

/**
 * Makes a finding's fix in `draft` (inside `session.edit`, so it is one undoable step). Returns
 * false when there is nothing to do (no fix, or the thing is gone), and then changes nothing.
 */
export function applyFix(
  draft: WorldInputs,
  f: Finding,
  opts: { allowGiven?: boolean } = {},
): boolean {
  if (!f.fix) return false;
  // What the author gave is never changed by a fix unless the author said so, in so many words.
  if (!opts.allowGiven && givenLinesOf(draft, f).length > 0) return false;
  return applyFixRaw(draft, f);
}

/** The tide the moons raise, written on the card; nothing else of the card changes. */
function syncTide(draft: WorldInputs): void {
  if (!draft.system) return;
  const tide = hostTideRangeM(draft.system);
  if (tide === undefined) delete draft.planet.tideRangeM;
  else draft.planet.tideRangeM = tide;
}

function applyFixRaw(draft: WorldInputs, f: Finding): boolean {
  if (!f.fix) return false;
  const d = f.data ?? {};
  switch (f.fix.id) {
    case "remove-portal": {
      if (!draft.space) return false;
      const before = draft.space.portals.length;
      draft.space.portals = draft.space.portals.filter((q) => q.id !== d.portal);
      return draft.space.portals.length < before;
    }
    case "sync-card":
      syncPlanetFromSystem(draft);
      return true;
    case "move-moon": {
      const system = draft.system;
      const moon = system?.moons.find((m) => m.id === d.moon);
      if (!system || !moon) return false;
      const facts = deriveMoon(system, moon, deriveSources(system));
      if (!facts) return false;
      // Just outside the break-up line when it is too close, just inside the stable limit when it is too far.
      const safeIn = (facts.rocheLooseKm * 1.15) / (1 - moon.eccentricity);
      const safeOut = (facts.stableLimitKm * 0.8) / (1 + moon.eccentricity);
      const tooClose = facts.warnings.some((w) => w.code === "inside-planet" || w.code === "roche");
      const target =
        !tooClose && facts.warnings.some((w) => w.code === "hill")
          ? Math.min(safeOut, moon.semiMajorKm)
          : safeIn;
      patchMoon(system, moon.id, { semiMajorKm: Math.round(target) });
      // Moving a moon changes the tides it raises, and only that: the card's day, tilt and the rest are the author's.
      syncTide(draft);
      return true;
    }
    case "move-place": {
      const to = asVec(d.to);
      if (!to || typeof d.id !== "string") return false;
      if (d.user === true) {
        const u = draft.userFeatures.find((x) => x.id === d.id);
        if (!u) return false;
        u.position = to;
        return true;
      }
      const op: EditOp = {
        op: "feature-move",
        id: `audit-${stableHash([d.id, to]).slice(0, 8)}`,
        stage: typeof d.stage === "string" ? (d.stage as "civilisations") : "civilisations",
        featureId: d.id,
        to,
      };
      draft.edits.push(op);
      return true;
    }
    case "biome-edits": {
      const lat = typeof d.lat === "number" ? d.lat : null;
      const lon = typeof d.lon === "number" ? d.lon : null;
      if (lat === null || lon === null) return false;
      const centre = latLonToVec((lat * Math.PI) / 180, (lon * Math.PI) / 180);
      const radiusKm = typeof d.radiusKm === "number" ? d.radiusKm : 300;
      const arcRad = radiusKm / (6371 * draft.planet.radiusEarth);
      const near = (c: readonly number[]): boolean =>
        Math.acos(
          Math.min(1, Math.max(-1, c[0]! * centre[0] + c[1]! * centre[1] + c[2]! * centre[2])),
        ) <=
        arcRad * 1.5;
      const before = draft.edits.length;
      draft.edits = draft.edits.filter(
        (e) => !(e.op === "brush" && e.stage === "biomes" && near(e.centre)),
      );
      if (draft.edits.length < before) return true;
      // No strokes of the author's explain it: leave a marker for the author to explain it with a ridge or an anomaly.
      draft.userFeatures.push({
        id: `audit-${stableHash([lat, lon]).slice(0, 8)}`,
        kind: "custom",
        position: centre,
        props: {
          name: "Unexplained biome",
          note: "The audit found a biome here that the climate does not give. Explain it with a ridge, an anomaly or a myth, or mark the finding intentional.",
        },
      });
      return true;
    }
    case "bend-statement": {
      const c = draft.story.find((x) => x.id === d.id);
      if (!c) return false;
      const next = applyConstraintFix(c, {
        id: "audit",
        text: "",
        patch: (d.patch ?? {}) as never,
        bent: typeof d.bent === "string" ? d.bent : "",
      });
      draft.story = draft.story.map((x) => (x.id === c.id ? next : x));
      return true;
    }
    case "unlink-entry": {
      const m = typeof d.id === "string" ? draft.featureMeta[d.id] : undefined;
      if (!m) return false;
      delete m.entryId;
      delete m.entryPath;
      return true;
    }
    default:
      return false;
  }
}

/** A finding's fix as a new copy of the inputs, for tests and previews (the screen uses `session.edit`). */
export function withFix(inputs: WorldInputs, f: Finding): WorldInputs {
  return updateInputs(inputs, (d) => void applyFix(d, f));
}

// ---- What a fix would change, before it is pressed ------------------------------------------------------------------------

/** One thing a fix changes: what, the value now, the value afterwards. */
export interface FixLine {
  what: string;
  before: string;
  after: string;
  /** The author brought this (a Given fact or place): the fix would change what they gave. */
  given: boolean;
}

export interface FixPreview {
  /** The button's words, naming the result ("Move Close Moon out to 9,600 km"). */
  result: string;
  lines: FixLine[];
  touchesGiven: boolean;
  /** The titles of the stages that go out of date afterwards (stages not built or locked are left out). */
  stale: string[];
}

const GIVEN_CARD: Record<string, string> = {
  dayHours: "fact-day",
  axialTiltDeg: "fact-tilt",
  yearDays: "fact-year",
};

const CARD_WORDS: Record<string, [string, (v: unknown) => string]> = {
  radiusEarth: ["radius", (v) => `${num(v)}× Earth`],
  gravityG: ["gravity", (v) => `${num(v)} g`],
  axialTiltDeg: ["tilt", (v) => `${num(v)}°`],
  dayHours: ["day", (v) => `${num(v)} h`],
  spin: ["spin", (v) => String(v)],
  fluxEarth: ["starlight", (v) => `${num(v)}× Earth's`],
  eccentricity: ["orbit shape", (v) => num(v)],
  yearDays: ["year", (v) => `${num(v)} days`],
  tidallyLocked: ["tidal locking", (v) => (v ? "locked" : "free")],
  tideRangeM: [
    "tides",
    (v) =>
      v === undefined
        ? "none"
        : typeof v === "number" && v >= 1000
          ? `${num(v / 1000)} km`
          : `${num(v)} m`,
  ],
};
const CARD_PREVIEW_KEYS = Object.keys(CARD_WORDS);

function num(v: unknown): string {
  if (typeof v !== "number") return String(v);
  return Math.abs(v) >= 100
    ? Math.round(v).toLocaleString("en-US")
    : String(Math.round(v * 100) / 100);
}

/** A place the author gave (with its position), not one the wizard chose for them. */
export const isGivenPlace = (u: { props: Record<string, unknown> }): boolean =>
  u.props.adopted === true && u.props.how !== "inferred";

/** Whether the card's value is the one the author gave (the Given fact is there and the card still says it). */
function holdsGiven(inputs: Readonly<WorldInputs>, key: string, card: number): boolean {
  const id = GIVEN_CARD[key];
  const g = id ? inputs.adopt?.given.find((x) => x.id === id) : undefined;
  return !!g && (g.value === undefined || Math.abs(g.value - card) <= 0.005 * Math.max(1, g.value));
}

const km = (v: number): string => `${Math.round(v).toLocaleString("en-US")} km`;
const sameValue = (a: unknown, b: unknown): boolean =>
  typeof a === "number" && typeof b === "number"
    ? Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))
    : JSON.stringify(a) === JSON.stringify(b);
const vecWords = (v: readonly number[]): string => {
  const { lat, lon } = vecToLatLon([v[0]!, v[1]!, v[2]!]);
  return placeWords((lat * 180) / Math.PI, (lon * 180) / Math.PI);
};

/**
 * What applying the fix would change of what the author gave: the Given facts and places. Empty when
 * it changes none (then the fix is applied in one press); `applyFix` refuses to run while this is not
 * empty, unless it is told the author agreed.
 */
export function givenLinesOf(inputs: Readonly<WorldInputs>, f: Finding): string[] {
  const d = f.data ?? {};
  switch (f.fix?.id) {
    case "move-place": {
      if (d.user !== true) return [];
      const u = inputs.userFeatures.find((x) => x.id === d.id);
      return u && isGivenPlace(u)
        ? [String(inputs.featureMeta[u.id]?.name ?? u.props.name ?? u.id)]
        : [];
    }
    case "sync-card": {
      const derived = deriveCard(systemOf(inputs)) as unknown as Record<string, unknown>;
      return Object.keys(GIVEN_CARD).flatMap((k) => {
        const card = (inputs.planet as unknown as Record<string, unknown>)[k];
        const want = derived[k];
        if (typeof card !== "number" || typeof want !== "number") return [];
        return holdsGiven(inputs, k, card) && !sameValue(card, want) ? [CARD_WORDS[k]![0]] : [];
      });
    }
    default:
      return [];
  }
}

/** The names of the stages a change makes out of date: the ones it reads, and all that read those. */
function stagesTouched(before: WorldInputs, after: WorldInputs): Set<string> {
  const out = new Set<string>();
  const reads: Record<string, string[]> = {
    tideRangeM: ["erosion"],
    dayHours: ["climate"],
    axialTiltDeg: ["climate"],
    fluxEarth: ["climate"],
    eccentricity: ["climate"],
    spin: ["climate"],
    tidallyLocked: ["climate"],
    greenhouseOffsetC: ["climate"],
    gravityG: ["height"],
    radiusEarth: ["height"],
    seaLevelM: ["height"],
  };
  const b = before.planet as unknown as Record<string, unknown>;
  const a = after.planet as unknown as Record<string, unknown>;
  for (const [k, stages] of Object.entries(reads))
    if (!sameValue(b[k], a[k])) for (const id of stages) out.add(id);
  const feat = (list: WorldInputs["userFeatures"]) =>
    new Map(list.map((u) => [u.id, JSON.stringify([u.kind, u.position])]));
  const fb = feat(before.userFeatures);
  const fa = feat(after.userFeatures);
  for (const u of [...before.userFeatures, ...after.userFeatures])
    if (fb.get(u.id) !== fa.get(u.id))
      out.add(u.kind === "settlement" ? "civilisations" : "landmarks");
  const ops = (e: WorldInputs["edits"]) => new Set(e.map((x) => JSON.stringify(x)));
  const ob = ops(before.edits);
  const oa = ops(after.edits);
  for (const e of [...before.edits, ...after.edits]) {
    const j = JSON.stringify(e);
    if (ob.has(j) !== oa.has(j) && "stage" in e && typeof e.stage === "string") out.add(e.stage);
  }
  return out;
}

/** The titles of the built stages that would be out of date after a change, in the stages' order. */
export function staleAfter(
  before: WorldInputs,
  after: WorldInputs,
  stages: readonly StageInfo[],
): string[] {
  const hit = stagesTouched(before, after);
  if (hit.size === 0) return [];
  let grew = true;
  while (grew) {
    grew = false;
    for (const s of stages)
      if (!hit.has(s.id) && s.deps.some((d) => hit.has(d))) {
        hit.add(s.id);
        grew = true;
      }
  }
  return stages
    .filter((s) => hit.has(s.id) && (s.status === "generated" || s.status === "edited"))
    .map((s) => s.title);
}

/**
 * What a finding's fix would change, worked out by making it on a copy: so the list and the change
 * cannot differ. Null when the finding has no fix or the fix has nothing to do.
 */
export function previewFix(
  inputs: WorldInputs,
  f: Finding,
  stages: readonly StageInfo[] = [],
): FixPreview | null {
  if (!f.fix) return null;
  let did = false;
  const after = updateInputs(inputs, (d) => void (did = applyFixRaw(d, f)));
  if (!did) return null;
  const lines: FixLine[] = [];
  const sb = inputs.system ? systemOf(inputs) : null;
  const sa = after.system ? systemOf(after) : null;
  if (sb && sa)
    for (const m of sa.moons) {
      const was = sb.moons.find((x) => x.id === m.id);
      if (was && was.semiMajorKm !== m.semiMajorKm)
        lines.push({
          what: `${m.name || m.id}'s distance from the planet`,
          before: km(was.semiMajorKm),
          after: km(m.semiMajorKm),
          given: false,
        });
    }
  const pb = inputs.planet as unknown as Record<string, unknown>;
  const pa = after.planet as unknown as Record<string, unknown>;
  for (const k of CARD_PREVIEW_KEYS) {
    if (sameValue(pb[k], pa[k])) continue;
    const [word, fmt] = CARD_WORDS[k]!;
    // A value the card never had (the year of an old record) is not a change the author would see.
    if (pb[k] === undefined && k !== "tideRangeM") continue;
    if (fmt(pb[k]) === fmt(pa[k])) continue;
    lines.push({
      what: `Planet card, ${word}`,
      before: fmt(pb[k]),
      after: fmt(pa[k]),
      given: typeof pb[k] === "number" && holdsGiven(inputs, k, pb[k] as number),
    });
  }
  const beforeU = new Map(inputs.userFeatures.map((u) => [u.id, u]));
  for (const u of after.userFeatures) {
    const was = beforeU.get(u.id);
    const name = String(after.featureMeta[u.id]?.name ?? u.props.name ?? u.id);
    if (!was)
      lines.push({
        what: `A marker "${name}"`,
        before: "none",
        after: `added near ${vecWords(u.position)}`,
        given: false,
      });
    else if (JSON.stringify(was.position) !== JSON.stringify(u.position))
      lines.push({
        what: name,
        before: vecWords(was.position),
        after: vecWords(u.position),
        given: isGivenPlace(was),
      });
  }
  if (after.edits.length < inputs.edits.length)
    lines.push({
      what: "Your brush strokes nearby",
      before: `${inputs.edits.length - after.edits.length} stroke${inputs.edits.length - after.edits.length === 1 ? "" : "s"}`,
      after: "taken away",
      given: false,
    });
  if (after.edits.length > inputs.edits.length) {
    const d = f.data ?? {};
    const name = typeof d.name === "string" ? d.name : f.where.label;
    const to = Array.isArray(d.to) ? vecWords(d.to as number[]) : "";
    if (!lines.some((l) => l.what === name))
      lines.push({
        what: name,
        before: f.where.label.replace(/^.*\(|\)$/g, ""),
        after: to,
        given: false,
      });
  }
  if ((after.space?.portals.length ?? 0) < (inputs.space?.portals.length ?? 0))
    lines.push({
      what: "Portals",
      before: String(inputs.space?.portals.length ?? 0),
      after: String(after.space?.portals.length ?? 0),
      given: false,
    });
  for (const [id, m] of Object.entries(inputs.featureMeta))
    if (m.entryPath && !after.featureMeta[id]?.entryPath)
      lines.push({
        what: `${m.name ?? "The place"}, link to the library`,
        before: m.entryPath,
        after: "removed",
        given: false,
      });
  if (JSON.stringify(after.story) !== JSON.stringify(inputs.story))
    lines.push({ what: "The statement", before: "as written", after: f.fix.detail, given: false });
  if (lines.length === 0)
    lines.push({ what: f.fix.label, before: "", after: f.fix.detail, given: false });

  const only = lines.length === 1 ? lines[0]! : null;
  const moon =
    typeof f.data?.moon === "string" ? sa?.moons.find((m) => m.id === f.data?.moon) : undefined;
  const result =
    f.fix.id === "move-moon" && moon
      ? `Move ${moon.name || moon.id} out to ${km(moon.semiMajorKm)}`
      : f.fix.id === "move-moon" && only
        ? f.fix.label
        : f.fix.id === "sync-card" && only
          ? `Set the card's ${only.what.replace("Planet card, ", "")} to ${only.after}`
          : f.fix.id === "move-place" && typeof f.data?.name === "string"
            ? f.fix.label.replace(/^Move it /, `Move ${f.data.name} `)
            : f.fix.label;
  return {
    result,
    lines,
    touchesGiven: lines.some((l) => l.given),
    stale: staleAfter(inputs, after, stages),
  };
}

// ---- What was checked ----------------------------------------------------------------------------------------------------------

export interface LevelCheck {
  level: AuditLevel;
  title: string;
  /** Checks that ran on this level (those switched off do not). */
  ran: number;
  /** Of those, how many found something to look at in this world, and none of them open. */
  passed: number;
  /** The titles of the checks that had nothing to look at. */
  nothing: string[];
  /** Why there was nothing, in a few words ("no regions yet"). */
  why: string;
  /** Switched off for this world. */
  off: number;
}

export interface CheckSummary {
  levels: LevelCheck[];
  ran: number;
  passed: number;
  nothing: number;
  off: number;
}

const NOTHING_WHY: Record<AuditLevel, string> = {
  space: "nothing there yet",
  system: "nothing there yet",
  surface: "the surface is not built yet",
  region: "no regions yet",
  site: "no sites yet",
  story: "no story statements yet",
};

/** Whether the world has anything for a check to look at. */
export const ruleLooks = (rule: AuditRule, ctx: AuditContext): boolean => {
  if (rule.needsSurface && !ctx.surface) return false;
  try {
    return rule.looksAt ? rule.looksAt(ctx) : true;
  } catch {
    return true;
  }
};

/** What the checks looked at, level by level: which passed, which had nothing to look at. */
export function checkSummary(ctx: AuditContext, found: readonly Finding[]): CheckSummary {
  const offSet = rulesOff(ctx.inputs);
  const levels: LevelCheck[] = AUDIT_LEVELS.map((level) => {
    const mine = AUDIT_RULES.filter((r) => r.level === level);
    const on = mine.filter((r) => !offSet.has(r.id));
    const nothing = on.filter((r) => !ruleLooks(r, ctx));
    const passed = on.filter((r) => ruleLooks(r, ctx) && !found.some((x) => x.rule === r.id));
    return {
      level,
      title: LEVEL_TITLES[level],
      ran: on.length,
      passed: passed.length,
      nothing: nothing.map((r) => r.title),
      why: NOTHING_WHY[level],
      off: mine.length - on.length,
    };
  });
  return {
    levels,
    ran: levels.reduce((n, l) => n + l.ran, 0),
    passed: levels.reduce((n, l) => n + l.passed, 0),
    nothing: levels.reduce((n, l) => n + l.nothing.length, 0),
    off: levels.reduce((n, l) => n + l.off, 0),
  };
}
