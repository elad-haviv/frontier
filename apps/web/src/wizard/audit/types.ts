/** The shapes of the audit: a finding, a rule, what a rule is given, and what a fix does. */
import type { Feature, Raster, WorldInputs } from "../core/index.ts";
import type { AuditKind, AuditLevel } from "./schema.ts";

export type { AuditKind, AuditLevel };

/** "note" is worth a look, "warning" probably is not what you meant, "problem" cannot be true in this world's physics. */
export type Severity = "note" | "warning" | "problem";
export const SEVERITY_ORDER: readonly Severity[] = ["problem", "warning", "note"];
export const SEVERITY_TITLES: Record<Severity, string> = {
  problem: "Cannot be true",
  warning: "Probably not meant",
  note: "Worth a look",
};

/** Where a finding is: enough to say it and to go there. */
export interface Where {
  level: AuditLevel;
  /** A sentence-sized name: "The Dust Sea (31°N, 12°E)". */
  label: string;
  /** For the surface: the position, degrees. */
  lat?: number;
  lon?: number;
  /** For other levels: what to open. */
  stage?: string;
  region?: string;
  site?: string;
  /** The picked thing on the level's screen (a plane, a moon). */
  ref?: string;
}

/** What the wizard can do about a finding. The change itself is `applyFix`, which edits a draft. */
export interface FixSpec {
  id: string;
  /** The button: "Put the biome back to what the climate gives". */
  label: string;
  /** One sentence: what it changes. */
  detail: string;
}

export interface Finding {
  /** Stable across runs: the rule and the thing it is about. Marks are kept by it. */
  key: string;
  rule: string;
  level: AuditLevel;
  kind: AuditKind;
  severity: Severity;
  where: Where;
  /** What is odd, in one sentence. */
  what: string;
  /** Why it disagrees with what the simulation would give, in one sentence. */
  why: string;
  fix?: FixSpec;
  /** Data the fix needs (small, JSON-safe). */
  data?: Record<string, unknown>;
}

/** What the rules read: the inputs, and (once built) the surface. Never written to. */
export interface AuditContext {
  inputs: Readonly<WorldInputs>;
  /** The surface at one grid size, when the world has been built. */
  surface: {
    n: number;
    rasters: Readonly<Record<string, Raster>>;
    features: readonly Feature[];
  } | null;
  /** Whether a library entry (by path) still exists; absent where it is not known. */
  entryExists?: ReadonlyMap<string, boolean>;
  /** Stage statuses of the surface, for "out of date". */
  stages?: readonly { id: string; title: string; status: string; reason: string | null }[];
}

export interface AuditRule {
  id: string;
  level: AuditLevel;
  kind: AuditKind;
  /** The name in the list of rules. */
  title: string;
  /** What it checks, in a sentence. */
  about: string;
  /** Needs the built surface to say anything. */
  needsSurface?: boolean;
  /**
   * Whether the world has anything for this check to look at (a moon, a region, a story statement).
   * Absent: it always has. Used to tell "checked and fine" from "had nothing to check".
   */
  looksAt?: (ctx: AuditContext) => boolean;
  check: (ctx: AuditContext) => Finding[];
}

/** What a fix preview needs of the stages: their order of dependence and what state they are in. */
export interface StageInfo {
  id: string;
  title: string;
  status: string;
  deps: readonly string[];
}
