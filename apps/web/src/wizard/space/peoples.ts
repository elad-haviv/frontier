/**
 * The peoples of the world's History, as the sky's "Whose constellations" chooser lists them.
 *
 * The History (Civilisations stage) is not saved; its peoples are there only once the world is
 * built, and a saved world just opened has none until it is built again. A constellation set that
 * belongs to one of them is therefore kept as a `culture` of the sky that remembers the people's
 * feature id and a copy of its name (never its place in the list), and is matched to the History
 * again each time it is read. Nothing here changes the world, and nothing is ever deleted.
 *
 * The matching rule, from the strongest sign to the weakest:
 *  1. the same id and the same name: the people is unchanged;
 *  2. the same name (ignoring case and spacing), when exactly one people and one set carry it: a
 *     people's feature id comes from where its homeland lies, so a change earlier in the pipeline
 *     that moves the homeland gives it a new id but, as a rule, leaves its name;
 *  3. the same id, when the people was renamed (by the author, or by the run) but did not move.
 * A set that matches none of these is "kept from an earlier history".
 */
import type { FeatureRow } from "../features/model.ts";
import { type Constellation, type SkyCulture, HOME_CULTURE } from "./schema.ts";

/** A people of the History, as the sky sees it. */
export interface WorldPeople {
  id: string;
  name: string;
}

/**
 * What is known of the peoples: "known" once the History has run at full size, "building" while
 * the full-size run is on its way (the peoples are only a sketch then), "absent" when the world is
 * not built or a saved world has not been built again yet.
 */
export interface PeoplesView {
  status: "known" | "building" | "absent";
  peoples: WorldPeople[];
  /**
   * The peoples come from a quick sketch of the History, because the full-size run never landed
   * (stopped, failed, or the world has no full size). They are listed, but a set is never called
   * kept on their word: only the full-size History can say a people is gone.
   */
  sketch?: boolean;
}

export const NO_PEOPLES: PeoplesView = { status: "absent", peoples: [] };

/** The peoples a built world's features hold, by the name the author or the History gave them. */
export function peoplesOfRows(rows: readonly FeatureRow[]): WorldPeople[] {
  const out: WorldPeople[] = [];
  for (const r of rows) {
    if (r.kind !== "people") continue;
    const own = typeof r.props["name"] === "string" ? (r.props["name"] as string) : "";
    const name = (r.name ?? own ?? "").trim();
    if (name) out.push({ id: r.id, name });
  }
  return out;
}

/**
 * What the peoples are, from the rows of a built world: `rows` is null before anything is built,
 * `historyBuilt` says the History stage has results, `fullPending` that the full-size run is still
 * on its way, `fullSize` that the rows come from the full-size run (not a quick sketch).
 */
export function peoplesView(
  rows: readonly FeatureRow[] | null,
  historyBuilt: boolean,
  fullPending: boolean,
  fullSize = true,
): PeoplesView {
  if (!rows || !historyBuilt) return NO_PEOPLES;
  if (fullPending) return { status: "building", peoples: [] };
  return { status: "known", peoples: peoplesOfRows(rows), ...(fullSize ? {} : { sketch: true }) };
}

/** A name as stored: the sky keeps at most this many characters of it. */
export const PEOPLE_NAME_MAX = 60;
/** A name as compared: stored length, no case, one space between words. */
const norm = (s: string): string =>
  s.slice(0, PEOPLE_NAME_MAX).trim().replace(/\s+/g, " ").toLocaleLowerCase();

/**
 * Which people each set that stands for one of the History's peoples is now, by the rule above.
 * A set with no match maps to null; a set that stands for no people of the History is not in the
 * result.
 */
export function matchPeoples(
  cultures: readonly SkyCulture[],
  peoples: readonly WorldPeople[],
): Map<string, WorldPeople | null> {
  const out = new Map<string, WorldPeople | null>();
  const open = cultures.filter((c) => c.people);
  for (const c of open) out.set(c.id, null);
  const left = (): { cs: SkyCulture[]; ps: WorldPeople[] } => {
    const taken = new Set([...out.values()].filter((p): p is WorldPeople => !!p).map((p) => p.id));
    return {
      cs: open.filter((c) => out.get(c.id) === null),
      ps: peoples.filter((p) => !taken.has(p.id)),
    };
  };
  // 1. Same id and same name.
  for (const c of open) {
    const { ps } = left();
    const hit = ps.find((p) => p.id === c.people!.id && norm(p.name) === norm(c.people!.name));
    if (hit) out.set(c.id, hit);
  }
  // 2. Same name, when only one set and one people carry it.
  {
    const { cs, ps } = left();
    for (const c of cs) {
      const key = norm(c.people!.name);
      if (cs.filter((x) => norm(x.people!.name) === key).length !== 1) continue;
      const same = ps.filter((p) => norm(p.name) === key);
      if (same.length === 1) out.set(c.id, same[0]!);
    }
  }
  // 3. Same id, for a people that was renamed but did not move.
  for (const c of open) {
    if (out.get(c.id)) continue;
    const { ps } = left();
    const hit = ps.find((p) => p.id === c.people!.id);
    if (hit) out.set(c.id, hit);
  }
  return out;
}

/** One entry of the chooser. */
export interface SkyChoice {
  /** The value of the option: a set's id, or `people:<id>` for a people with no set yet. */
  value: string;
  name: string;
  /** How many constellations it has. */
  count: number;
  /** The set it is (null for a people of the History that has none yet). */
  cultureId: string | null;
  /** The people of the History it stands for, if it is one. */
  people: WorldPeople | null;
}

export interface SkyChoices {
  shared: SkyChoice;
  /** The peoples of the History, in its own order (a set kept for one whose name or place changed is among them). */
  history: SkyChoice[];
  /** Peoples the author added by hand. */
  added: SkyChoice[];
  /** Sets of a people no longer in the History: kept, not deleted. */
  kept: SkyChoice[];
  status: PeoplesView["status"];
  /** The peoples listed come from a sketch of the History. */
  sketch: boolean;
}

const countOf = (cs: readonly Constellation[], id: string): number =>
  cs.filter((c) => c.cultureId === id).length;

/**
 * The chooser's entries: the shared set, the peoples of the History (each with its count, "none"
 * when it has no set yet), the author's own peoples, and what is kept from an earlier History.
 * While the peoples are not known, the sets that stand for one are listed with the History's under
 * the name they were given, never as kept.
 */
export function skyChoices(
  cultures: readonly SkyCulture[],
  constellations: readonly Constellation[],
  view: PeoplesView,
): SkyChoices {
  const real = cultures.filter((c) => c.id !== HOME_CULTURE.id);
  const known = view.status === "known";
  // Only the full-size History can say that a people is gone.
  const sure = known && view.sketch !== true;
  const match = matchPeoples(real, known ? view.peoples : []);
  const choiceOf = (c: SkyCulture, people: WorldPeople | null, name: string): SkyChoice => ({
    value: c.id,
    name,
    count: countOf(constellations, c.id),
    cultureId: c.id,
    people,
  });
  const history: SkyChoice[] = [];
  const kept: SkyChoice[] = [];
  const added: SkyChoice[] = [];
  const used = new Set<string>();
  for (const c of real) {
    if (!c.people) {
      added.push(choiceOf(c, null, c.name));
      continue;
    }
    const p = match.get(c.id) ?? null;
    if (p) used.add(p.id);
    if (p) {
      history.push(choiceOf(c, p, p.name));
    } else if (sure) {
      if (countOf(constellations, c.id) > 0) kept.push(choiceOf(c, null, c.people.name || c.name));
    } else {
      history.push(choiceOf(c, null, c.people.name || c.name));
    }
  }
  if (known) {
    for (const p of view.peoples) {
      if (used.has(p.id)) continue;
      history.push({ value: `people:${p.id}`, name: p.name, count: 0, cultureId: null, people: p });
    }
    // The History's own order: its peoples first as it lists them.
    const order = new Map(view.peoples.map((p, i) => [p.id, i]));
    history.sort(
      (a, b) => (order.get(a.people?.id ?? "") ?? 1e9) - (order.get(b.people?.id ?? "") ?? 1e9),
    );
  }
  return {
    shared: {
      value: HOME_CULTURE.id,
      name: HOME_CULTURE.name,
      count: countOf(constellations, HOME_CULTURE.id),
      cultureId: HOME_CULTURE.id,
      people: null,
    },
    history,
    added,
    kept,
    status: view.status,
    sketch: view.sketch === true,
  };
}

/** The words after a name in the chooser: "(4)", or "(none yet)". */
export const countWords = (n: number): string => (n === 0 ? "(none yet)" : `(${n})`);

/** Every entry of the chooser in one list. */
export const allChoices = (c: SkyChoices): SkyChoice[] => [
  c.shared,
  ...c.history,
  ...c.added,
  ...c.kept,
];

/** The entry a value picks (a set's id, or `people:<id>`), following a set that has since been made for a `people:` one. */
export function choiceFor(c: SkyChoices, value: string): SkyChoice | null {
  const all = allChoices(c);
  const hit = all.find((x) => x.value === value);
  if (hit) return hit;
  if (value.startsWith("people:")) return all.find((x) => x.people?.id === value.slice(7)) ?? null;
  return null;
}
