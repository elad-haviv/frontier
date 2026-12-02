/**
 * The audit engine: one list of rules from every level, one way to run them (all at once, or a rule
 * at a time so a screen stays responsive), marks that silence a finding, and fixes that go through
 * the ordinary edit path. Read-only: nothing here changes the world unless `applyFix` is called, with
 * a draft inside `session.edit`, so every fix is one undoable step.
 */
import { type EditOp, type WorldInputs, stableHash, updateInputs } from "../core/index.ts";
import { latLonToVec } from "../core/util.ts";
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
} from "./types.ts";
import { deriveMoon } from "../system/moons.ts";
import { deriveSources } from "../system/derive.ts";
import { syncPlanetFromSystem } from "../system/link.ts";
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
  });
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
export function applyFix(draft: WorldInputs, f: Finding): boolean {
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
      const safeIn = (facts.rocheLooseKm * 1.15) / (1 - moon.eccentricity);
      const safeOut = (facts.stableLimitKm * 0.8) / (1 + moon.eccentricity);
      const target = safeIn < safeOut ? (safeIn + safeOut) / 2 : safeIn;
      patchMoon(system, moon.id, { semiMajorKm: Math.round(target) });
      syncPlanetFromSystem(draft);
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
