/**
 * Why a height map built from hints is out of date, in words (stage 40): the hints as a build
 * uses them before a change and after it, compared. Small and alone, so the map page can say it.
 */
import type { MapFeature } from "@frontier/schema";
import type { Hint } from "./tied.ts";

/** What a tied hint is, as the reason says it: "holds a peak", "is a lake". */
const HOLDS: Record<string, string> = {
  peak: "holds a peak",
  lake: "is a lake",
  highland: "is a highland",
  marsh: "is a marsh",
  river: "is a river",
  road: "is a road",
};

export interface StaleReason {
  /** "you moved the marker “Mt. Corran”, which holds a peak" */
  text: string;
  /** "“Mt. Corran” holds a peak", for the toast; the feature's kind when it has no name. */
  short: string;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The first change between the hints before and after that a build would see, said as what the
 * owner did to a feature. Null when the change is not one of a feature's (the hints themselves
 * changed, on this device or another), so the row says only that the hints changed.
 */
export function staleReason(
  before: readonly Hint[],
  after: readonly Hint[],
  drawnBefore: readonly MapFeature[],
  drawnAfter: readonly MapFeature[],
): StaleReason | null {
  const tied = (hs: readonly Hint[]) =>
    new Map(
      hs.filter((h) => h.state === "accepted" && h.by.startsWith("feature:")).map((h) => [h.by, h]),
    );
  const was = tied(before);
  const now = tied(after);
  const say = (by: string, did: string, kind: string): StaleReason => {
    const id = by.slice("feature:".length);
    const f = drawnAfter.find((x) => x.id === id) ?? drawnBefore.find((x) => x.id === id);
    const old = drawnBefore.find((x) => x.id === id);
    const name = (old?.label ?? f?.label ?? "").trim();
    const what = f ? f.kind : "feature";
    const holds = HOLDS[kind] ?? "holds a hint";
    // A feature that no longer holds its hint is said in the past: "which held a peak".
    const still = now.has(by);
    const verb = still ? holds : holds.replace(/^holds/, "held").replace(/^is/, "was");
    const named = name ? `the ${what} “${name}”` : `a ${what}`;
    return {
      text: `you ${did} ${named}, which ${verb}`,
      short: `${name ? `“${name}”` : `A ${what}`} ${verb}`,
    };
  };
  for (const [by, h] of was) {
    const n = now.get(by);
    if (!n) {
      const id = by.slice("feature:".length);
      const gone = !drawnAfter.some((x) => x.id === id);
      return say(by, gone ? "removed" : h.kind === "peak" ? "renamed" : "restyled", h.kind);
    }
    if (n.kind !== h.kind) return say(by, "restyled", h.kind);
    if (!same(n.at, h.at)) return say(by, "moved", h.kind);
    if (!same(n.points, h.points)) return say(by, "reshaped", h.kind);
    if (!same(n.name, h.name)) return say(by, "renamed", h.kind);
  }
  for (const [by, h] of now) if (!was.has(by)) return say(by, "restyled", h.kind);
  return null;
}
