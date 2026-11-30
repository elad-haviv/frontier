/**
 * What a re-run of Civilisations changed, in four short lines an author can use: the states that
 * stand now (kept, gone, new), the peoples and settlements, how many people there are, and the
 * size of the history. Pure: it reads only the two worlds' features.
 */
import type { Feature, Vec3 } from "../../../wizard/index.ts";
import { civSummary, peopleText } from "../../../wizard/features/civ.ts";

const nameOf = (f: Feature): string => {
  const n = f.props["name"];
  return typeof n === "string" && n.trim() ? n.trim() : "an unnamed state";
};

const standing = (features: readonly Feature[]): Feature[] =>
  features.filter(
    (f) => f.stage === "civilisations" && f.kind === "state" && f.props["alive"] !== false,
  );

/** "A, B and C", at most `max` names and then "and 2 more". */
function listOf(names: readonly string[], max = 4): string {
  if (names.length <= max) return names.join(", ");
  return `${names.slice(0, max).join(", ")} and ${names.length - max} more`;
}

const dist2 = (a: Vec3, b: Vec3): number =>
  (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** Settlements of the new world that have none of the old world's within about 250 km. */
function inNewPlaces(before: readonly Feature[], after: readonly Feature[]): number {
  const places = (fs: readonly Feature[]): Vec3[] =>
    fs.flatMap((f) =>
      f.stage === "civilisations" && f.kind === "settlement" && f.geom === "point"
        ? [f.position]
        : [],
    );
  const old = places(before);
  const reach = 0.04 * 0.04;
  return places(after).filter((p) => !old.some((q) => dist2(p, q) < reach)).length;
}

const n = (v: number, one: string, many: string): string => `${v} ${v === 1 ? one : many}`;

/** The lines of the compare for Civilisations, or null when either world has no history. */
export function civCompareLines(
  before: readonly Feature[],
  after: readonly Feature[],
): string[] | null {
  const a = civSummary(before);
  const b = civSummary(after);
  if (!a || !b) return null;
  const was = standing(before).map(nameOf);
  const now = standing(after).map(nameOf);
  const kept = now.filter((x) => was.includes(x));
  const gone = was.filter((x) => !now.includes(x));
  const fresh = now.filter((x) => !was.includes(x));
  const states = [`States now: ${was.length} → ${now.length}.`];
  if (kept.length > 0) states.push(`Kept: ${listOf(kept)}.`);
  if (gone.length > 0) states.push(`Gone: ${listOf(gone)}.`);
  if (fresh.length > 0) states.push(`New: ${listOf(fresh)}.`);
  const moved = inNewPlaces(before, after);
  return [
    states.join(" "),
    `Peoples: ${a.peoples} → ${b.peoples}. Settlements: ${a.settlements} → ${b.settlements} (${moved} in new places).`,
    `People: ${peopleText(a.population)} → ${peopleText(b.population)}.`,
    `History: ${n(a.events, "event", "events")} → ${n(b.events, "event", "events")}, ${n(a.wars, "war", "wars")} → ${n(b.wars, "war", "wars")}.`,
  ];
}
